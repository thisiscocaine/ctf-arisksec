module Mutations
  class SubmitFlag < BaseMutation
    argument :event_slug, String, required: true
    argument :challenge_id, ID, required: true
    argument :flag, String, required: true
    type Types::SubmitFlagPayloadType
    def resolve(event_slug:, challenge_id:, flag:)
      result = ChallengeEngine.new(user: current_user!(context), event_slug: event_slug, challenge_id: challenge_id, submitted_flag: flag).call
      { result: result }
    rescue ChallengeEngine::Rejected => e
      raise GraphQL::ExecutionError, e.message
    end
  end
end
