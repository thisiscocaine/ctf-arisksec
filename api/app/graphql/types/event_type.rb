module Types
  class EventType < BaseObject
    field :id, ID, null: false
    field :slug, String, null: false
    field :title, String, null: false
    field :summary, String, null: true
    field :status, String, null: false
    field :starts_at, GraphQL::Types::ISO8601DateTime, null: true
    field :ends_at, GraphQL::Types::ISO8601DateTime, null: true
    field :required_challenges, Integer, null: false
    field :completed_challenges, Integer, null: false
    field :registered, Boolean, null: false

    def required_challenges = object.event_challenges.where(required: true).count
    def completed_challenges = Solve.where(user: context[:current_user], event: object, challenge_id: object.event_challenges.select(:challenge_id)).distinct.count(:challenge_id)
    def registered = EventRegistration.exists?(user: context[:current_user], event: object)
  end
end
