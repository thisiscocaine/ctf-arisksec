class CognitoAuthorizationState
  class Rejected < StandardError; end
  class Unavailable < StandardError; end

  Snapshot = Struct.new(:username, :sub, :email, :email_verified, :enabled, :groups, keyword_init: true)

  def initialize(client: nil)
    @client = client || Aws::CognitoIdentityProvider::Client.new(region: ENV.fetch('AWS_REGION'))
    @user_pool_id = ENV.fetch('COGNITO_USER_POOL_ID')
  end

  # Reads account state and group membership from Cognito itself. JWT group
  # claims are snapshots and are not authoritative for deprovisioning.
  def fetch!(username:, expected_sub:, include_groups: true)
    lookup = @client.admin_get_user(user_pool_id: @user_pool_id, username: username.to_s)
    attributes = lookup.user_attributes.each_with_object({}) { |attribute, values| values[attribute.name] = attribute.value }
    actual_sub = attributes['sub'].to_s
    unless secure_equal?(actual_sub, expected_sub.to_s)
      raise Rejected, 'Cognito subject does not match the provisioned identity.'
    end

    groups = include_groups && lookup.enabled ? groups_for(lookup.username) : []
    Snapshot.new(
      username: lookup.username,
      sub: actual_sub,
      email: attributes['email'].to_s.strip.downcase,
      email_verified: attributes['email_verified'].to_s.downcase == 'true',
      enabled: lookup.enabled == true,
      groups: groups
    )
  rescue Aws::CognitoIdentityProvider::Errors::UserNotFoundException,
         Aws::CognitoIdentityProvider::Errors::NotAuthorizedException => _error
    raise Rejected, 'Cognito identity is unavailable.'
  rescue Aws::Errors::ServiceError => error
    Rails.logger.warn("cognito_identity_state_failed code=#{error.class.name}")
    raise Unavailable
  end

  private

  def groups_for(username)
    names = []
    token = nil
    loop do
      arguments = { user_pool_id: @user_pool_id, username: username, limit: 60 }
      arguments[:next_token] = token if token.present?
      response = @client.admin_list_groups_for_user(**arguments)
      names.concat(response.groups.map(&:group_name).compact)
      token = response.next_token
      break if token.blank?
    end
    names.uniq.sort
  end

  def secure_equal?(left, right)
    left.present? && right.present? && left.bytesize == right.bytesize &&
      ActiveSupport::SecurityUtils.secure_compare(left, right)
  end
end
