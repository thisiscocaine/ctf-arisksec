require 'net/http'
require 'json'
require 'uri'

class CognitoTokenVerifier
  MAX_TOKEN_BYTES = 16 * 1024
  MAX_JWKS_BYTES = 256 * 1024
  CLOCK_SKEW_SECONDS = 30

  def verify!(access_token, id_token)
    if access_token.blank? || id_token.blank? || access_token.bytesize > MAX_TOKEN_BYTES || id_token.bytesize > MAX_TOKEN_BYTES
      raise JWT::DecodeError, 'Missing or oversized tokens'
    end

    region = ENV.fetch('AWS_REGION')
    pool_id = ENV.fetch('COGNITO_USER_POOL_ID')
    client_id = ENV.fetch('COGNITO_CLIENT_ID')
    issuer = "https://cognito-idp.#{region}.amazonaws.com/#{pool_id}"
    jwks_url = "#{issuer}/.well-known/jwks.json"
    keys = jwks_for(jwks_url)

    access = decode(access_token, keys, issuer, nil)
    id = decode(id_token, keys, issuer, client_id)
    verify_time_claims!(access)
    verify_time_claims!(id)

    raise JWT::DecodeError, 'Invalid access token use' unless access['token_use'] == 'access'
    raise JWT::DecodeError, 'Invalid access token client' unless secure_equal?(access['client_id'], client_id)
    raise JWT::DecodeError, 'Invalid ID token use' unless id['token_use'] == 'id'
    raise JWT::DecodeError, 'Subject mismatch' unless secure_equal?(access['sub'], id['sub'])
    raise JWT::DecodeError, 'Email is not verified' unless id['email_verified'] == true
    raise JWT::DecodeError, 'Email is missing' if id['email'].blank?

    # Cognito emits origin_jti and auth_time on the access/ID token pair when
    # token revocation is enabled. Requiring both prevents mixing a fresh
    # access token with a stale ID token carrying old group membership.
    unless secure_equal?(access['origin_jti'], id['origin_jti']) &&
           access['auth_time'].is_a?(Numeric) && id['auth_time'].is_a?(Numeric) &&
           access['auth_time'].to_i == id['auth_time'].to_i
      raise JWT::DecodeError, 'Access and ID tokens are from different sessions'
    end

    access_groups = normalized_groups(access['cognito:groups'])
    id_groups = normalized_groups(id['cognito:groups'])
    raise JWT::DecodeError, 'Access and ID token group claims differ' unless access_groups == id_groups

    access_level = authentication_level(access['acr'])
    id_level = authentication_level(id['acr'])
    raise JWT::DecodeError, 'Access and ID token authentication levels differ' unless access_level == id_level
    access_amr = normalized_groups(access['amr'])
    id_amr = normalized_groups(id['amr'])
    raise JWT::DecodeError, 'Access and ID token authentication methods differ' unless access_amr == id_amr

    {
      sub: id.fetch('sub'),
      email: id.fetch('email').strip.downcase,
      email_verified: true,
      handle: id['custom:handle'],
      cognito_username: id['cognito:username'] || access['username'],
      groups: access_groups,
      issued_at: [access.fetch('iat'), id.fetch('iat')].min,
      auth_time: id.fetch('auth_time'),
      authentication_level: id_level,
      authentication_methods: id_amr,
      origin_jti: access.fetch('origin_jti')
    }
  end

  private

  def decode(token, keys, issuer, audience)
    options = {
      algorithms: ['RS256'],
      jwks: keys,
      verify_iss: true,
      iss: issuer,
      verify_expiration: true,
      verify_not_before: true,
      leeway: CLOCK_SKEW_SECONDS
    }
    if audience
      options[:verify_aud] = true
      options[:aud] = audience
    else
      options[:verify_aud] = false
    end
    JWT.decode(token, nil, true, options).first
  end

  def verify_time_claims!(claims)
    now = Time.now.to_i
    issued_at = claims['iat']
    raise JWT::DecodeError, 'Invalid issued-at claim' unless issued_at.is_a?(Numeric) && issued_at <= now + CLOCK_SKEW_SECONDS
    expires_at = claims['exp']
    raise JWT::DecodeError, 'Invalid expiration claim' unless expires_at.is_a?(Numeric) && expires_at > now - CLOCK_SKEW_SECONDS
    not_before = claims['nbf']
    if not_before && (!not_before.is_a?(Numeric) || not_before > now + CLOCK_SKEW_SECONDS)
      raise JWT::DecodeError, 'Token is not yet valid'
    end
  end

  def normalized_groups(value)
    Array(value).grep(String).uniq.sort
  end

  def authentication_level(value)
    return 1 if value.blank?

    match = value.to_s.match(/\Aurn:cognito:loa:([1-4])\z/)
    raise JWT::DecodeError, 'Invalid Cognito authentication level' unless match
    match[1].to_i
  end

  def secure_equal?(left, right)
    a = left.to_s
    b = right.to_s
    a.present? && b.present? && a.bytesize == b.bytesize && ActiveSupport::SecurityUtils.secure_compare(a, b)
  end

  def jwks_for(url)
    body = Rails.cache.fetch("cognito-jwks:#{url}", expires_in: 6.hours) do
      uri = URI(url)
      response = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 3, read_timeout: 3) do |http|
        http.get(uri.request_uri)
      end
      unless response.is_a?(Net::HTTPSuccess) && response.body.to_s.bytesize <= MAX_JWKS_BYTES
        raise JWT::DecodeError, 'Identity provider key service unavailable'
      end
      JSON.parse(response.body)
    end
    JWT::JWK::Set.new(body)
  end
end
