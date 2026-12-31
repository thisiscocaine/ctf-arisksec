module Mutations
  class SetEventStatus < BaseMutation
    argument :event_slug, String, required: true
    argument :status, String, required: true
    type Types::EventType

    ALLOWED_TRANSITIONS = {
      'draft' => %w[registration],
      'registration' => %w[live draft],
      'live' => %w[ended],
      'ended' => []
    }.freeze

    def resolve(event_slug:, status:)
      admin!(context)
      CtfEvent.transaction do
        event = CtfEvent.lock.find_by!(slug: event_slug)
        unless CtfEvent.statuses.key?(status) && (event.status == status || ALLOWED_TRANSITIONS.fetch(event.status).include?(status))
          raise GraphQL::ExecutionError, 'Invalid event status transition.'
        end

        if %w[registration live].include?(status)
          required = event.event_challenges.where(required: true)
          raise GraphQL::ExecutionError, 'Attach at least one required challenge before opening an event.' if required.none?
          valid_challenges = event.event_challenges.joins(:challenge)
            .where(challenges: { active: true })
            .where("challenges.flag_hmac REGEXP ?", '^[0-9a-fA-F]{64}$').count
          if valid_challenges != event.event_challenges.count
            raise GraphQL::ExecutionError, 'Every attached challenge must be active and have a valid configured flag before opening registration or launching an event.'
          end
        end
        event.update!(status: status)
        event
      end
    end
  end
end
