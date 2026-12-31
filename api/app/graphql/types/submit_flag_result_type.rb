module Types
  class SubmitFlagResultType < BaseObject
    field :correct, Boolean, null: false
    field :already_solved, Boolean, null: false
    field :points, Integer, null: false
    field :event_completed, Boolean, null: false
    field :certificate_id, String, null: true
    field :message, String, null: false
  end
  class SubmitFlagPayloadType < BaseObject
    field :result, SubmitFlagResultType, null: false
  end
end
