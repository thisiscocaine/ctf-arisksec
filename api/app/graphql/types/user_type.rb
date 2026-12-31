module Types
  class UserType < BaseObject
    field :id, ID, null: false
    field :email, String, null: false
    field :handle, String, null: false
    field :role, String, null: false
  end
end
