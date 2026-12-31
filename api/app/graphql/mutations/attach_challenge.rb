module Mutations
  class AttachChallenge < BaseMutation
    argument :event_slug, String, required: true
    argument :challenge_slug, String, required: true
    argument :required, Boolean, required: false, default_value: true
    type Types::EventType

    def resolve(event_slug:, challenge_slug:, required:)
      admin!(context)
      CtfEvent.transaction do
        event = CtfEvent.lock.find_by!(slug: event_slug)
        raise GraphQL::ExecutionError, 'Challenges can only be attached while an event is a draft.' unless event.draft?
        challenge = Challenge.find_by!(slug: challenge_slug, active: true)
        EventChallenge.find_or_create_by!(event: event, challenge: challenge) { |link| link.required = required }
        event
      end
    end
  end
end
