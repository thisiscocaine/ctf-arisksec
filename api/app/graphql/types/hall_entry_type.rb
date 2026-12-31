module Types
  class HallEntryType < BaseObject
    field :rank, Integer, null: false
    field :handle, String, null: false
    field :points, Integer, null: false
    field :completed_events, Integer, null: false
  end
end
