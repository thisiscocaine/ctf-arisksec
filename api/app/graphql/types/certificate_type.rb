module Types
  class CertificateType < BaseObject
    field :id, ID, null: false
    field :uuid, String, null: false
    field :event_title, String, null: false
    field :issued_at, GraphQL::Types::ISO8601DateTime, null: false
    field :verification_url, String, null: false
    field :credly_status, String, null: false
    def event_title = object.event.title
    def verification_url = "#{ENV.fetch('API_PUBLIC_BASE', 'https://api.sagarpanthi.com.np')}/credentials/#{object.uuid}"
  end
end
