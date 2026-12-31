module Types
  class LeaderboardEntryType < BaseObject
    field :rank, Integer, null: false
    field :handle, String, null: false
    field :points, Integer, null: false
    field :solves, Integer, null: false
  end
end
