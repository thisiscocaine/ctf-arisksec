module Mutations
  class RegisterForEvent < BaseMutation
    argument :event_slug, String, required: true
    type Types::EventType

    def resolve(event_slug:)
      user = current_user!(context)
      CtfEvent.transaction do
        event = CtfEvent.lock.find_by!(slug: event_slug)
        raise GraphQL::ExecutionError, 'Registration is closed.' unless event.registration?

        EventRegistration.create_or_find_by!(user_id: user.id, event_id: event.id) do |row|
          row.registered_at = Time.current
        end
        event
      end
    end
  end
end
