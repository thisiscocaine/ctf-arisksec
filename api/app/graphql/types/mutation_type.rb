module Types
  class MutationType < BaseObject
    field :submit_flag, mutation: Mutations::SubmitFlag
    field :register_for_event, mutation: Mutations::RegisterForEvent
    field :create_team, mutation: Mutations::CreateTeam
    field :join_team, mutation: Mutations::JoinTeam
    field :create_event, mutation: Mutations::CreateEvent
    field :create_challenge, mutation: Mutations::CreateChallenge
    field :set_challenge_flag, mutation: Mutations::SetChallengeFlag
    field :attach_challenge, mutation: Mutations::AttachChallenge
    field :set_event_status, mutation: Mutations::SetEventStatus
  end
end
