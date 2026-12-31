require_relative 'boot'
require 'rails'
require 'active_model/railtie'
require 'active_record/railtie'
require 'action_controller/railtie'
require_relative '../lib/api_request_body_limit'
Bundler.require(*Rails.groups)

module CtfArisksecApi
  class Application < Rails::Application
    config.load_defaults 8.0
    config.api_only = true
    config.filter_parameters += %i[password newPassword password_confirmation confirmationCode resetCode accessToken idToken access_token id_token authorization code flag csrf_token invite_code email username credential challengeId]
    config.autoload_lib(ignore: %w[assets tasks])
    config.cache_store = :memory_store, { size: 64.megabytes, expires_in: 30.minutes }
    config.middleware.insert_before 0, ApiRequestBodyLimit
    config.middleware.insert_after ApiRequestBodyLimit, Rack::Cors do
      allow do
        frontend_origin = ENV['FRONTEND_ORIGIN'].presence || (Rails.env.development? ? 'http://localhost:5173' : nil)
        raise 'FRONTEND_ORIGIN must be set before starting the API' if frontend_origin.blank?
        origins frontend_origin
        resource '*', headers: %w[Content-Type Accept X-CSRF-Token], methods: %i[get post put options delete], credentials: true, max_age: 600
      end
    end
    config.action_dispatch.default_headers = {
      'X-Content-Type-Options' => 'nosniff', 'X-Frame-Options' => 'DENY',
      'Referrer-Policy' => 'no-referrer', 'Permissions-Policy' => 'camera=(), microphone=(), geolocation=()',
      'Cache-Control' => 'no-store'
    }
    if ENV['RAILS_ENV'] == 'production'
      config.active_record.encryption.primary_key = ENV.fetch('AR_ENCRYPTION_PRIMARY_KEY')
      config.active_record.encryption.deterministic_key = ENV.fetch('AR_ENCRYPTION_DETERMINISTIC_KEY')
      config.active_record.encryption.key_derivation_salt = ENV.fetch('AR_ENCRYPTION_SALT')
    else
      config.active_record.encryption.primary_key = ENV.fetch('AR_ENCRYPTION_PRIMARY_KEY', 'development-only-primary-key-change-before-deploy-00000000000000000000000000000000')
      config.active_record.encryption.deterministic_key = ENV.fetch('AR_ENCRYPTION_DETERMINISTIC_KEY', 'development-only-deterministic-key-00000000000000000000000000000000')
      config.active_record.encryption.key_derivation_salt = ENV.fetch('AR_ENCRYPTION_SALT', 'development-only-salt-change-before-deploy-0000000000000000000000000000000000000000000000000000000000000000')
    end
  end
end
