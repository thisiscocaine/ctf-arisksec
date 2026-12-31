class SessionsController < ApplicationController
  def create
    require_exact_origin!
    AbuseLimiter.enforce!(user: nil, ip: request.remote_ip, bucket: 'session:create', limit: 40, window: 600)
    tokens = params.permit(:accessToken, :idToken)
    identity = CognitoTokenVerifier.new.verify!(tokens[:accessToken], tokens[:idToken])
    user = CognitoUserProvisioner.new(identity).call
    render json: issue_session!(
      user,
      authenticated_at: Time.at(identity.fetch(:auth_time)).utc,
      authentication_level: identity.fetch(:authentication_level, 1)
    )
  rescue ChallengeEngine::Rejected, CognitoUserProvisioner::Rejected, CognitoAuthorizationState::Rejected
    render json: { error: 'Authentication could not be verified. Sign in again.' }, status: :unauthorized
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity verification is temporarily unavailable.' }, status: :service_unavailable
  rescue JWT::DecodeError, KeyError, ActiveRecord::RecordInvalid, ApplicationController::Unauthorized => _error
    render json: { error: 'Authentication could not be verified.' }, status: :unauthorized
  end

  # Exchanges a fresh Cognito authentication (not a token refresh) for a
  # one-use, short-lived step-up authorization on the existing Rails session.
  def reauthenticate
    require_csrf!
    session = current_web_session
    raise Unauthorized, 'Sign in required.' unless session

    tokens = params.permit(:accessToken, :idToken)
    identity = CognitoTokenVerifier.new.verify!(tokens[:accessToken], tokens[:idToken])
    user = session.user
    raise Unauthorized, 'Reauthentication subject mismatch.' unless secure_equal(identity.fetch(:sub), user.cognito_sub)

    auth_time = Time.at(identity.fetch(:auth_time)).utc
    now = Time.current
    raise Unauthorized, 'A fresh sign-in is required.' if auth_time < 5.minutes.ago || auth_time > now + 30.seconds
    raise Unauthorized, 'A fresh sign-in is required.' unless auth_time.to_i > session.authenticated_at.to_i

    live = CognitoAuthorizationState.new.fetch!(
      username: user.cognito_username.presence || user.email,
      expected_sub: user.cognito_sub,
      include_groups: true
    )
    unless live.enabled && live.email_verified
      CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, remove_passkeys: true, demote: true)
      raise Unauthorized, 'The Cognito account is not active.'
    end

    live_admin = live.groups.include?('platform-admins')
    if user.role == 'admin' && !live_admin
      CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, demote: true)
      raise Unauthorized, 'Administrator group membership has been removed.'
    end
    if live_admin && identity.fetch(:authentication_level, 1).to_i < 4
      raise Unauthorized, 'Members of the administrator group must complete password plus TOTP authentication.'
    end

    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: user.cognito_sub)
      identity_state.lock!
      locked_user = User.lock.find(user.id)
      locked_session = WebSession.lock.find(session.id)
      cutoff = [identity_state.tokens_valid_after, locked_user.cognito_tokens_valid_after].compact.max
      raise Unauthorized, 'This authentication predates a security revocation.' if cutoff && auth_time <= cutoff
      raise Unauthorized, 'The session is no longer active.' if locked_session.revoked_at.present? || locked_session.expires_at <= now
      locked_session.update!(
        step_up_expires_at: 3.minutes.from_now,
        step_up_authentication_level: identity.fetch(:authentication_level, 1).to_i
      )
    end
    head :no_content
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: session&.user&.cognito_sub, remove_passkeys: true, demote: true) if session&.user
    render json: { error: 'The identity is no longer active.' }, status: :unauthorized
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity verification is temporarily unavailable.' }, status: :service_unavailable
  rescue JWT::DecodeError, KeyError, ActiveRecord::RecordInvalid, ApplicationController::Unauthorized => _error
    render json: { error: 'Recent reauthentication could not be verified.' }, status: :unauthorized
  end

  def show
    session = current_web_session
    return render json: { user: nil }, status: :unauthorized unless session && session.expires_at.future?
    session.update_column(:last_seen_at, Time.current)
    render json: { user: session.user.public_json, csrfToken: session.csrf_token }
  end

  def destroy
    require_csrf!
    session = current_web_session
    raise Unauthorized, 'Sign in required.' unless session

    CognitoSessionRevoker.revoke!(cognito_sub: session.user.cognito_sub)
    response.set_header('Set-Cookie', "#{SESSION_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0")
    head :no_content
  end

  private

  def secure_equal(left, right)
    a = left.to_s
    b = right.to_s
    a.present? && b.present? && a.bytesize == b.bytesize && ActiveSupport::SecurityUtils.secure_compare(a, b)
  end
end
