class PasskeysController < ApplicationController
  ALLOWED_TRANSPORTS = %w[usb nfc ble hybrid internal].freeze
  MAX_CREDENTIAL_BYTES = 64 * 1024
  MAX_PASSKEYS_PER_USER = 10

  def registration_options
    require_csrf!
    session = current_web_session
    raise Unauthorized, 'Sign in required.' unless session
    live = current_cognito_state!(session.user, include_groups: true)

    options = nil
    challenge = nil
    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: session.user.cognito_sub)
      identity_state.lock!
      user = User.lock.find(session.user_id)
      locked_session = WebSession.lock.find(session.id)
      ensure_session_active!(locked_session)
      ensure_live_authorization!(user, live)
      required_assurance = live.groups.include?('platform-admins') ? 4 : 1
      step_up_assurance = consume_step_up!(locked_session, user, required_level: required_assurance)
      AbuseLimiter.enforce!(user: user, bucket: 'webauthn:register', limit: 5, window: 3600)
      raise ActionController::BadRequest, 'The passkey limit for this account has been reached.' if user.passkeys.count >= MAX_PASSKEYS_PER_USER
      user.update!(webauthn_user_handle: WebAuthn.generate_user_handle) if user.webauthn_user_handle.blank?
      options = WebAuthn::Credential.options_for_create(
        user: { id: user.webauthn_user_handle, name: user.email, display_name: user.handle },
        exclude: user.passkeys.pluck(:external_id),
        authenticator_selection: { resident_key: 'required', user_verification: 'required' },
        attestation: 'none'
      )
      challenge = WebauthnChallenge.create!(
        challenge_id: SecureRandom.uuid, user: user, web_session: locked_session,
        purpose: 'registration', challenge: options.challenge,
        expires_at: 3.minutes.from_now, security_generation: user.passkey_generation,
        required_assurance_level: step_up_assurance
      )
    end
    render json: { challengeId: challenge.challenge_id, options: options.as_json }
  rescue ChallengeEngine::Rejected
    render json: { error: 'Passkey enrollment is temporarily rate-limited.' }, status: :too_many_requests
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: session.user.cognito_sub, remove_passkeys: true, demote: true) if session&.user
    render json: { error: 'The account is no longer authorized.' }, status: :unauthorized
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity verification is temporarily unavailable.' }, status: :service_unavailable
  end

  def registration_verify
    require_csrf!
    session = current_web_session
    raise Unauthorized, 'Sign in required.' unless session
    challenge_value, challenge_generation, required_assurance = WebauthnChallenge.transaction do
      challenge = WebauthnChallenge.lock.find_by!(
        challenge_id: params[:challengeId], user_id: session.user_id,
        web_session_id: session.id, purpose: 'registration'
      )
      ensure_live_challenge!(challenge)
      challenge.update!(used_at: Time.current)
      [challenge.challenge, challenge.security_generation, challenge.required_assurance_level]
    end

    live = current_cognito_state!(session.user, include_groups: true)
    credential = WebAuthn::Credential.from_create(credential_payload!)
    submitted_transports = params.dig(:credential, :response, :transports)
    transports = Array(submitted_transports).map(&:to_s).select { |value| ALLOWED_TRANSPORTS.include?(value) }.uniq
    label = params[:label].to_s.strip.first(48).presence || 'My passkey'

    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: session.user.cognito_sub)
      identity_state.lock!
      user = User.lock.find(session.user_id)
      locked_session = WebSession.lock.find(session.id)
      ensure_session_active!(locked_session)
      ensure_live_authorization!(user, live)
      unless challenge_generation.to_i == user.passkey_generation.to_i
        raise ActionController::BadRequest, 'The account security state changed. Start passkey registration again.'
      end
      if live.groups.include?('platform-admins') && required_assurance.to_i < 4
        raise Unauthorized, 'Administrator passkeys require recent password and TOTP authentication.'
      end
      raise ActionController::BadRequest, 'The passkey limit for this account has been reached.' if user.passkeys.count >= MAX_PASSKEYS_PER_USER
      credential.verify(challenge_value, user_verification: true)
      Passkey.create!(
        user: user, external_id: credential.id, public_key: credential.public_key,
        sign_count: credential.sign_count, transports: transports, label: label,
        enrollment_assurance_level: required_assurance
      )
    end
    render json: { ok: true }
  rescue WebAuthn::Error, ActiveRecord::RecordNotFound, ActiveRecord::RecordNotUnique,
         ActionController::ParameterMissing, ActionController::BadRequest, ActiveRecord::RecordInvalid
    render json: { error: 'Passkey registration could not be verified. Request a new challenge and try again.' }, status: :unprocessable_entity
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: session.user.cognito_sub, remove_passkeys: true, demote: true) if session&.user
    render json: { error: 'The account is no longer authorized.' }, status: :unauthorized
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity verification is temporarily unavailable.' }, status: :service_unavailable
  rescue ChallengeEngine::Rejected
    render json: { error: 'Passkey enrollment is temporarily rate-limited.' }, status: :too_many_requests
  end

  def authentication_options
    require_exact_origin!
    AbuseLimiter.enforce!(user: nil, ip: request.remote_ip, bucket: 'webauthn:login:ip', limit: 30, window: 600)
    options = WebAuthn::Credential.options_for_get(allow: [], user_verification: 'required')
    challenge = WebauthnChallenge.create!(
      challenge_id: SecureRandom.uuid, user: nil, purpose: 'authentication',
      challenge: options.challenge, expires_at: 3.minutes.from_now
    )
    render json: { challengeId: challenge.challenge_id, options: options.as_json }
  rescue ChallengeEngine::Rejected
    render json: { error: 'Passkey sign-in is temporarily rate-limited.' }, status: :too_many_requests
  end

  def authentication_verify
    require_exact_origin!
    AbuseLimiter.enforce!(user: nil, ip: request.remote_ip, bucket: 'webauthn:verify:ip', limit: 30, window: 600)
    challenge_value = WebauthnChallenge.transaction do
      challenge = WebauthnChallenge.lock.find_by!(challenge_id: params[:challengeId], purpose: 'authentication')
      ensure_live_challenge!(challenge)
      challenge.update!(used_at: Time.current)
      challenge.challenge
    end

    credential = WebAuthn::Credential.from_get(credential_payload!)
    candidate = Passkey.includes(:user).find_by!(external_id: credential.id)
    candidate_user = candidate.user
    live = CognitoAuthorizationState.new.fetch!(
      username: candidate_user.cognito_username.presence || candidate_user.email,
      expected_sub: candidate_user.cognito_sub,
      include_groups: true
    )
    unless live.enabled && live.email_verified && live.email.present?
      CognitoSessionRevoker.revoke!(cognito_sub: candidate_user.cognito_sub, remove_passkeys: true, demote: true)
      raise Unauthorized, 'The identity is no longer active.'
    end

    payload = nil
    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: candidate_user.cognito_sub)
      identity_state.lock!
      user = User.lock.find(candidate_user.id)
      stored = Passkey.lock.find_by!(id: candidate.id, user_id: user.id)
      AbuseLimiter.enforce!(user: user, bucket: 'webauthn:verify:user', limit: 8, window: 600)
      if live.groups.include?('platform-admins') && stored.enrollment_assurance_level.to_i < 4
        raise Unauthorized, 'This passkey predates administrator enrollment assurance. Sign in with password and TOTP, then register a new passkey.'
      end

      expected_user_handle = user.webauthn_user_handle.to_s
      returned_user_handle = credential.user_handle.to_s
      unless expected_user_handle.present? && returned_user_handle.present? &&
             expected_user_handle.bytesize == returned_user_handle.bytesize &&
             ActiveSupport::SecurityUtils.secure_compare(expected_user_handle, returned_user_handle)
        raise WebAuthn::Error, 'Authenticator user handle does not match the credential owner'
      end

      credential.verify(
        challenge_value,
        public_key: stored.public_key,
        sign_count: stored.sign_count,
        user_verification: true
      )
      stored.update!(sign_count: [stored.sign_count.to_i, credential.sign_count.to_i].max, last_used_at: Time.current)

      # Refresh identity attributes/roles from Cognito, not from cached JWT
      # claims. A removed group demotes and revokes old admin sessions before
      # a fresh competitor session is issued.
      was_admin = user.role == 'admin'
      is_admin = live.groups.include?('platform-admins')
      user.cognito_username = live.username
      user.email = live.email
      user.role = is_admin ? 'admin' : 'competitor'
      now = Time.current
      if was_admin && !is_admin
        # An observed admin demotion revokes all previously issued sessions.
        identity_state.update!(tokens_valid_after: [identity_state.tokens_valid_after, now].compact.max)
        user.cognito_tokens_valid_after = [user.cognito_tokens_valid_after, now].compact.max
        user.web_sessions.where(revoked_at: nil).update_all(revoked_at: now, updated_at: now)
      elsif !was_admin && is_admin
        # Promotion must not upgrade already-open competitor sessions (which
        # may have level-3 passkey assurance) into admin sessions just because
        # the shared User row now carries role=admin.
        user.web_sessions.where(revoked_at: nil).update_all(revoked_at: now, updated_at: now)
      end
      user.save!
      payload = issue_session_record!(user, authenticated_at: Time.current, authentication_level: 3)
    end
    render json: payload
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: candidate_user&.cognito_sub, remove_passkeys: true, demote: true) if candidate_user
    render json: { error: 'Passkey authentication failed. Request a new challenge and try again.' }, status: :unauthorized
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity verification is temporarily unavailable.' }, status: :service_unavailable
  rescue ChallengeEngine::Rejected
    render json: { error: 'Passkey sign-in is temporarily rate-limited.' }, status: :too_many_requests
  rescue WebAuthn::Error, ActiveRecord::RecordNotFound, ActiveRecord::RecordNotUnique,
         ActionController::ParameterMissing, ActionController::BadRequest, ActiveRecord::RecordInvalid
    render json: { error: 'Passkey authentication failed. Request a new challenge and try again.' }, status: :unauthorized
  end

  def destroy
    require_csrf!
    session = current_web_session
    raise Unauthorized, 'Sign in required.' unless session
    live = current_cognito_state!(session.user, include_groups: true)

    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: session.user.cognito_sub)
      identity_state.lock!
      user = User.lock.find(session.user_id)
      locked_session = WebSession.lock.find(session.id)
      ensure_session_active!(locked_session)
      ensure_live_authorization!(user, live)
      required_assurance = live.groups.include?('platform-admins') ? 4 : 1
      consume_step_up!(locked_session, user, required_level: required_assurance)
      passkey = user.passkeys.lock.find_by!(external_id: params[:credential_id])
      if user.passkeys.count == 1 && live.groups.include?('platform-admins')
        raise ActionController::BadRequest, 'At least one recovery-capable sign-in method must remain.'
      end
      passkey.destroy!
      user.update!(passkey_generation: user.passkey_generation.to_i + 1)
    end
    head :no_content
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: session.user.cognito_sub, remove_passkeys: true, demote: true) if session&.user
    render json: { error: 'The account is no longer authorized.' }, status: :unauthorized
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity verification is temporarily unavailable.' }, status: :service_unavailable
  rescue ActiveRecord::RecordNotFound
    render json: { error: 'Passkey not found.' }, status: :not_found
  end

  private

  def current_cognito_state!(user, include_groups:)
    state = CognitoAuthorizationState.new.fetch!(
      username: user.cognito_username.presence || user.email,
      expected_sub: user.cognito_sub,
      include_groups: include_groups
    )
    unless state.enabled && state.email_verified
      CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, remove_passkeys: true, demote: true)
      raise Unauthorized, 'The Cognito account is not active.'
    end
    if user.role == 'admin' && !state.groups.include?('platform-admins')
      CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, demote: true)
      raise Unauthorized, 'Administrator group membership has been removed.'
    end
    state
  end

  def ensure_live_authorization!(user, live)
    if user.role == 'admin' && !live.groups.include?('platform-admins')
      raise Unauthorized, 'Administrator membership has been removed. Sign in again.'
    end
  end

  def ensure_session_active!(session)
    raise Unauthorized, 'The session is no longer active.' if session.revoked_at.present? || session.expires_at <= Time.current
  end

  def ensure_live_challenge!(challenge)
    if challenge.used_at.present? || challenge.expires_at <= Time.current
      raise WebAuthn::Error, 'Challenge expired or already consumed'
    end
  end

  def credential_payload!
    value = params.require(:credential)
    unless value.is_a?(ActionController::Parameters) && value.to_unsafe_h.to_json.bytesize <= MAX_CREDENTIAL_BYTES
      raise ActionController::BadRequest, 'Credential payload is invalid or too large.'
    end
    value.to_unsafe_h
  end
end
