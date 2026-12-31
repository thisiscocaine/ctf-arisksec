# WebAuthn relies on an exact, configured origin and RP ID. Never allow a
# wildcard, substring match, or an operator-unconfigured production origin.
frontend_origin = ENV['FRONTEND_ORIGIN'].presence || (Rails.env.development? ? 'http://localhost:5173' : nil)
rp_id = ENV['WEBAUTHN_RP_ID'].presence || (Rails.env.development? ? 'localhost' : nil)
raise 'FRONTEND_ORIGIN must be set before starting the API' if frontend_origin.blank?
raise 'WEBAUTHN_RP_ID must be set before starting the API' if rp_id.blank?

unless frontend_origin.match?(%r{\Ahttps://[^/]+\z}) || Rails.env.development? && frontend_origin.match?(%r{\Ahttp://localhost(?::\d+)?\z})
  raise 'FRONTEND_ORIGIN must be an exact HTTPS origin (localhost HTTP is development-only)'
end

WebAuthn.configure do |config|
  config.allowed_origins = [frontend_origin]
  config.allowed_top_origins = []
  config.verify_cross_origin = true
  config.rp_id = rp_id
  config.rp_name = 'CTF-arisksec'
  config.credential_options_timeout = 120_000
  config.algorithms = %w[ES256 RS256 EdDSA]
end
