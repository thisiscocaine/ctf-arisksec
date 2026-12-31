class PasswordRecoveriesController < ApplicationController
  GENERIC_START_MESSAGE = 'If an account exists for that address, a recovery code will be sent.'

  def create
    require_exact_origin!
    email = normalized_email
    AbuseLimiter.enforce!(user: nil, ip: request.remote_ip, bucket: 'password-recovery:start:ip', limit: 10, window: 600)
    AbuseLimiter.enforce!(user: nil, ip: email_rate_key(email), bucket: 'password-recovery:start:email', limit: 3, window: 3600)
    CognitoPasswordRecovery.new.request_code!(email)
    render json: { message: GENERIC_START_MESSAGE }, status: :accepted
  rescue ChallengeEngine::Rejected
    render json: { message: GENERIC_START_MESSAGE }, status: :accepted
  rescue CognitoPasswordRecovery::Unavailable
    render json: { error: 'Password recovery is temporarily unavailable.' }, status: :service_unavailable
  end

  def update
    require_exact_origin!
    email = normalized_email
    code = params[:confirmationCode].to_s.strip
    password = params[:newPassword].to_s
    raise ActionController::BadRequest unless code.bytesize.between?(4, 128) && password.bytesize.between?(15, 128)

    AbuseLimiter.enforce!(user: nil, ip: request.remote_ip, bucket: 'password-recovery:confirm:ip', limit: 8, window: 600)
    AbuseLimiter.enforce!(user: nil, ip: email_rate_key(email), bucket: 'password-recovery:confirm:email', limit: 8, window: 3600)
    CognitoPasswordRecovery.new.confirm!(email: email, code: code, new_password: password)
    head :no_content
  rescue ChallengeEngine::Rejected
    render json: { error: 'The recovery request could not be completed. Check the code and try again.' }, status: :too_many_requests
  rescue CognitoPasswordRecovery::InvalidCode
    render json: { error: 'The recovery request could not be completed. Check the code and try again.' }, status: :unprocessable_entity
  rescue CognitoPasswordRecovery::Unavailable
    render json: { error: 'Password recovery is temporarily unavailable.' }, status: :service_unavailable
  end

  private

  def normalized_email
    email = params[:email].to_s.strip.downcase
    raise ActionController::BadRequest unless email.bytesize.between?(6, 320) && email.match?(/\A[^\s@]+@[^\s@]+\.[^\s@]+\z/)
    email
  end

  def email_rate_key(email)
    "password-recovery-email:#{Digest::SHA256.hexdigest(email)}"
  end
end
