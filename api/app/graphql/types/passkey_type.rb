module Types
  class PasskeyType < BaseObject
    field :credential_id, String, null: false
    field :friendly_credential_name, String, null: true
    def credential_id = object.external_id
    def friendly_credential_name = object.label
  end
end
