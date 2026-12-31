module Mutations
  class SetChallengeFlag < BaseMutation
    argument :challenge_slug, String, required: true
    argument :flag, String, required: true
    type Types::ChallengeType

    def resolve(challenge_slug:, flag:)
      admin!(context)
      normalized = flag.to_s.strip
      raise GraphQL::ExecutionError, 'Flag must be 12–256 characters.' unless normalized.bytesize.between?(12, 256)

      Challenge.transaction do
        challenge = Challenge.lock.find_by!(slug: challenge_slug)
        # Serialize flag updates with event lifecycle transitions. The event row
        # locks use the same lock target as SetEventStatus, preventing a race in
        # which a draft is published while its flag is being changed.
        event_ids = challenge.event_challenges.pluck(:event_id)
        events = CtfEvent.where(id: event_ids).order(:id).lock.to_a
        if events.any? { |event| !event.draft? }
          raise GraphQL::ExecutionError, 'A challenge flag cannot be changed after its event has been published.'
        end

        challenge.update!(flag_hmac: OpenSSL::HMAC.hexdigest('SHA256', ENV.fetch('FLAG_HMAC_KEY'), normalized))
        challenge
      end
    end
  end
end
