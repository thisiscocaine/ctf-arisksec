class ApplicationController < ActionController::API
  class Unauthorized < StandardError; end
  SESSION_COOKIE = '__Host-ctfarisksec'

  before_action :set_security_headers

  rescue_from Unauthorized do |error|
    render json: { error: error.message }, status: :unauthorized
  end
  rescue_from ActionController::InvalidAuthenticityToken do
    render json: { error: 'Request origin or CSRF token could not be verified.' }, status: :forbidden
  end
  rescue_from ActionController::BadRequest do
    render json: { error: 'The request is invalid.' }, status: :bad_request
  end

  private

  def set_security_headers
    response.headers['Cache-Control'] = 'no-store'
    response.headers['Pragma'] = 'no-cache'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['X-Permitted-Cross-Domain-Policies'] = 'none'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=(), payment=()'
    response.headers['Cross-Origin-Resource-Policy'] = 'same-site'
    response.headers['Content-Security-Policy'] = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
  end

  def require_exact_origin!
    expected = ENV['FRONTEND_ORIGIN'].to_s
    origin = request.headers['Origin'].to_s
    valid = expected.present? && origin.bytesize == expected.bytesize &&
      ActiveSupport::SecurityUtils.secure_compare(origin, expected)
    raise ActionController::BadRequest, 'Origin validation failed' unless valid
  end

  def current_web_session
    raw = cookies_from_header[SESSION_COOKIE]
    return nil if raw.blank? || raw.bytesize > 256

    WebSession.active.includes(:user).find_by(token_digest: Digest::SHA256.hexdigest(raw))
  end

  def current_user
    @current_user ||= current_web_session&.user
  end

  def cookies_from_header
    @cookies_from_header ||= request.headers['Cookie'].to_s.split(';').filter_map do |part|
      key, value = part.strip.split('=', 2)
      [key, value] if key.present? && value.present?
    end.to_h
  end

  def require_session!
    raise Unauthorized, 'Sign in required.' unless current_user
  end

  def issue_session!(user, authenticated_at:, authentication_level:)
    response_payload = nil
    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: user.cognito_sub)
      identity_state.lock!
      locked_user = User.lock.find(user.id)
      cutoff = [identity_state.tokens_valid_after, locked_user.cognito_tokens_valid_after].compact.max
      auth_time = authenticated_at.to_time.utc
      raise Unauthorized, 'This authentication predates a security revocation. Sign in again.' if cutoff && auth_time <= cutoff
      response_payload = issue_session_record!(locked_user, authenticated_at: auth_time, authentication_level: authentication_level)
    end
    response_payload
  end

  # Called only while the caller holds CognitoIdentityState and User row locks
  # in that order. Passkey login uses this to serialize credential verification,
  # session creation, and password-recovery revocation.
  def issue_session_record!(user, authenticated_at:, authentication_level:)
    raw = SecureRandom.urlsafe_base64(48)
    csrf = SecureRandom.urlsafe_base64(32)
    session_ttl = user.role == 'admin' ? 15.minutes : 2.hours
    expires_at = session_ttl.from_now
    WebSession.create!(
      user: user,
      token_digest: Digest::SHA256.hexdigest(raw),
      csrf_token: csrf,
      expires_at: expires_at,
      authenticated_at: authenticated_at,
      authentication_level: authentication_level.to_i.clamp(1, 4),
      last_seen_at: Time.current,
      user_agent_digest: Digest::SHA256.hexdigest(request.user_agent.to_s)[0, 32]
    )
    response.set_header(
      'Set-Cookie',
      "#{SESSION_COOKIE}=#{raw}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=#{session_ttl.to_i}; Expires=#{expires_at.httpdate}"
    )
    { user: user.public_json, csrfToken: csrf }
  end

  def consume_step_up!(session, _user, required_level:)
    assurance_level = session.step_up_authentication_level.to_i
    valid = session.step_up_expires_at.present? && session.step_up_expires_at.future? &&
      assurance_level >= required_level.to_i.clamp(1, 4)
    raise Unauthorized, 'Recent reauthentication is required for this passkey operation.' unless valid

    session.update!(step_up_expires_at: nil, step_up_authentication_level: 0)
    assurance_level
  end

  def require_csrf!
    require_exact_origin!
    session = current_web_session
    supplied = request.headers['X-CSRF-Token'].to_s
    valid = session && supplied.present? && supplied.bytesize == session.csrf_token.bytesize &&
      ActiveSupport::SecurityUtils.secure_compare(session.csrf_token, supplied)
    raise ActionController::InvalidAuthenticityToken unless valid
  end
end
