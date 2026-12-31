class GraphqlController < ApplicationController
  MAX_QUERY_BYTES = 20 * 1024

  def execute
    require_csrf!
    session = current_web_session
    raise Unauthorized, 'Sign in required.' unless session
    user = session.user
    live = verify_live_identity_and_privileges!(user)

    query = params[:query].to_s
    raise ActionController::BadRequest, 'GraphQL query is missing or too large.' if query.blank? || query.bytesize > MAX_QUERY_BYTES

    AbuseLimiter.enforce!(user: user, bucket: 'graphql', limit: 180, window: 60)
    result = nil

    # Serialize the complete resolver execution against logout/password reset.
    # A revoker takes these locks in the same identity-state -> user order.
    # Therefore an already-running mutation completes before revocation, or it
    # starts after revocation and is rejected; it cannot commit after revocation.
    CognitoIdentityState.transaction do
      identity_state = CognitoIdentityState.create_or_find_by!(cognito_sub: user.cognito_sub)
      identity_state.lock!
      locked_user = User.lock.find(user.id)
      locked_session = WebSession.lock.find(session.id)
      cutoff = [identity_state.tokens_valid_after, locked_user.cognito_tokens_valid_after].compact.max
      if locked_session.revoked_at.present? || locked_session.expires_at <= Time.current ||
         (cutoff && locked_session.authenticated_at <= cutoff)
        raise Unauthorized, 'The session has been revoked or is no longer valid.'
      end

      if locked_user.role == 'admin'
        unless live.groups.include?('platform-admins') && locked_session.authentication_level.to_i >= 3
          raise Unauthorized, 'Administrator authorization has changed. Sign in again.'
        end
      end

      result = CtfArisksecSchema.execute(
        query,
        variables: ensure_hash(params[:variables]),
        context: { current_user: locked_user, current_session: locked_session }
      ).to_h
      # Do not commit partial resolver writes when GraphQL reports execution errors.
      raise ActiveRecord::Rollback if result['errors'].present?
    end
    render json: result
  rescue ChallengeEngine::Rejected
    render json: { error: 'API request rate limit exceeded. Please retry shortly.' }, status: :too_many_requests
  rescue CognitoAuthorizationState::Unavailable
    render json: { error: 'Identity authorization is temporarily unavailable. Retry shortly.' }, status: :service_unavailable
  rescue CognitoAuthorizationState::Rejected
    CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, remove_passkeys: true, demote: true) if user
    render json: { error: 'The account is no longer active.' }, status: :unauthorized
  end

  private

  def verify_live_identity_and_privileges!(user)
    live = CognitoAuthorizationState.new.fetch!(
      username: user.cognito_username.presence || user.email,
      expected_sub: user.cognito_sub,
      include_groups: true
    )
    unless live.enabled && live.email_verified
      CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, remove_passkeys: true, demote: true)
      raise ApplicationController::Unauthorized, 'The Cognito account is not active.'
    end

    if user.role == 'admin' && !live.groups.include?('platform-admins')
      CognitoSessionRevoker.revoke!(cognito_sub: user.cognito_sub, demote: true)
      raise ApplicationController::Unauthorized, 'Administrator group membership has been removed.'
    end
    live
  end

  def ensure_hash(value)
    case value
    when ActionController::Parameters then value.to_unsafe_h
    when Hash then value
    else {}
    end
  end
end
