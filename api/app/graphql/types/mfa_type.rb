module Types
  class MfaType < BaseObject
    field :totp_enabled, Boolean, null: false
  end
end
