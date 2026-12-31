class CognitoPasswordRecovery
  class InvalidCode < StandardError; end
  class Unavailable < StandardError; end

  def initialize(client: nil)
    @client = client || Aws::CognitoIdentityProvider::Client.new(region: ENV.fetch('AWS_REGION'))
    @client_id = ENV.fetch('COGNITO_CLIENT_ID')
    @user_pool_id = ENV.fetch('COGNITO_USER_POOL_ID')
  end

  def request_code!(email)
    @client.forgot_password(client_id: @client_id, username: normalize_email(email))
  rescue Aws::CognitoIdentityProvider::Errors::UserNotFoundException,
         Aws::CognitoIdentityProvider::Errors::InvalidParameterException,
         Aws::CognitoIdentityProvider::Errors::NotAuthorizedException,
         Aws::CognitoIdentityProvider::Errors::CodeDeliveryFailureException
    # Deliberately indistinguishable from success to avoid account enumeration.
    nil
  rescue Aws::Errors::ServiceError => error
    Rails.logger.warn("cognito_password_recovery_request_failed code=#{error.class.name}")
    raise Unavailable
  end

  def confirm!(email:, code:, new_password:)
    normalized = normalize_email(email)

    # Resolve the immutable Cognito subject before changing the password. The
    # lookup is deliberately performed before validating the code; all lookup
    # and code failures map to the same public response, so this does not expose
    # account existence. It also means a Cognito lookup outage cannot leave a
    # changed password with still-live Rails sessions.
    cognito_user = @client.admin_get_user(user_pool_id: @user_pool_id, username: normalized)
    cognito_sub = cognito_user.user_attributes.find { |attribute| attribute.name == 'sub' }&.value
    raise Unavailable, 'Cognito did not return a subject identifier.' if cognito_sub.blank?

    @client.confirm_forgot_password(
      client_id: @client_id,
      username: normalized,
      confirmation_code: code,
      password: new_password
    )

    # Always write the persistent per-subject revocation ledger, even if this
    # Cognito identity has never been provisioned as a Rails user. Revoke all
    # web sessions, passkeys and outstanding user-bound WebAuthn challenges.
    CognitoSessionRevoker.revoke!(cognito_sub: cognito_sub, remove_passkeys: true)

    begin
      @client.admin_user_global_sign_out(user_pool_id: @user_pool_id, username: cognito_user.username)
    rescue Aws::Errors::ServiceError => error
      Rails.logger.warn("cognito_global_signout_failed code=#{error.class.name}")
    end
    true
  rescue Aws::CognitoIdentityProvider::Errors::CodeMismatchException,
         Aws::CognitoIdentityProvider::Errors::ExpiredCodeException,
         Aws::CognitoIdentityProvider::Errors::UserNotFoundException,
         Aws::CognitoIdentityProvider::Errors::InvalidPasswordException,
         Aws::CognitoIdentityProvider::Errors::InvalidParameterException,
         Aws::CognitoIdentityProvider::Errors::NotAuthorizedException => _error
    raise InvalidCode
  rescue Aws::Errors::ServiceError => error
    Rails.logger.warn("cognito_password_recovery_confirm_failed code=#{error.class.name}")
    raise Unavailable
  end

  private

  def normalize_email(value)
    value.to_s.strip.downcase
  end
end
