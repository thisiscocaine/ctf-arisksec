class CognitoUserProvisioner
  class Rejected < StandardError; end

  def initialize(identity, authorization_state: CognitoAuthorizationState.new)
    @identity = identity
    @authorization_state = authorization_state
  end

  def call
    subject = @identity.fetch(:sub).to_s
    username = @identity[:cognito_username].presence || @identity.fetch(:email)
    live = @authorization_state.fetch!(username: username, expected_sub: subject, include_groups: true)
    unless live.enabled && live.email_verified && live.email.present?
      CognitoSessionRevoker.revoke!(cognito_sub: subject, remove_passkeys: true, demote: true)
      raise Rejected, 'Cognito account is disabled or its email is not verified.'
    end

    authentication_time = Time.at(@identity.fetch(:auth_time)).utc
    level = @identity.fetch(:authentication_level, 1).to_i
    live_admin = live.groups.include?('platform-admins')
    # Cognito LOA 4 is password + TOTP. A low-assurance password-only login may
    # enter the account as a competitor to configure TOTP, but never inherits
    # administrator permissions from a stale database role or group claim.
    desired_role = live_admin && level >= 4 ? 'admin' : 'competitor'
    revoked_admin = false
    user = nil

    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: subject)
      identity_state.lock!
      user = User.lock.find_by(cognito_sub: subject)
      cutoff = [identity_state.tokens_valid_after, user&.cognito_tokens_valid_after].compact.max
      if cutoff && authentication_time <= cutoff
        raise Rejected, 'This authentication predates a security revocation. Sign in again.'
      end

      user ||= User.new(cognito_sub: subject)
      was_admin = user.persisted? && user.role == 'admin'
      # A live Cognito administrator who signs in without the required TOTP
      # assurance is downgraded to a competitor session, but is not globally
      # locked out: they must be able to reach account security and enroll TOTP.
      # Actual group removal is different: revoke every session and advance the
      # immutable-subject cutoff before rejecting this pre-change login.
      revoked_admin = was_admin && !live_admin
      promoted_admin = user.persisted? && user.role != 'admin' && desired_role == 'admin'
      if revoked_admin
        now = Time.current
        identity_state.update!(tokens_valid_after: [identity_state.tokens_valid_after, now].compact.max)
        user.cognito_tokens_valid_after = [user.cognito_tokens_valid_after, now].compact.max
        user.web_sessions.where(revoked_at: nil).update_all(revoked_at: now, updated_at: now)
      elsif promoted_admin
        # A competitor's pre-existing level-3 passkey/session must not inherit
        # organizer permissions when a Cognito group is added later. The user
        # is promoted only from this fresh ACR-4 login; revoke all older Rails
        # sessions before the new session is issued by SessionsController.
        now = Time.current
        user.web_sessions.where(revoked_at: nil).update_all(revoked_at: now, updated_at: now)
      end

      user.cognito_username = live.username
      user.email = live.email
      user.handle = normalized_handle(@identity[:handle], live.email, subject)
      user.role = desired_role
      user.save!
    end

    raise Rejected, 'Administrator group membership changed. Sign in again.' if revoked_admin
    user
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: subject, remove_passkeys: true, demote: true)
    raise Rejected, 'Cognito identity is disabled, missing, or no longer verified.'
  rescue CognitoAuthorizationState::Unavailable
    raise
  rescue ActiveRecord::RecordNotUnique => error
    Rails.logger.warn("cognito_user_provisioning_conflict code=#{error.class.name}")
    raise Rejected, 'The identity could not be provisioned safely. Sign in again.'
  end

  private

  def normalized_handle(value, email, subject)
    candidate = value.to_s.strip
    candidate = email.split('@', 2).first.to_s.gsub(/[^A-Za-z0-9_-]/, '_')[0, 24] if candidate.blank?
    candidate = "user_#{subject.delete('-')[0, 8]}" if candidate.length < 3
    candidate = candidate.gsub(/[^A-Za-z0-9_-]/, '_')[0, 24]
    candidate = "user_#{subject.delete('-')[0, 8]}" if candidate.length < 3
    candidate
  end
end
