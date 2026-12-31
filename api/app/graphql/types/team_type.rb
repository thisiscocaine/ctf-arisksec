module Types
  class TeamType < BaseObject
    field :id, ID, null: false
    field :name, String, null: false
    field :member_count, Integer, null: false
    field :is_owner, Boolean, null: false
    def member_count = object.team_memberships.count
    def is_owner = object.owner_id == context[:current_user].id
  end
end
