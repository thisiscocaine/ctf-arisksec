module Mutations
  class JoinTeam < BaseMutation
    argument :invite_code, String, required: true
    type Types::TeamType
    def resolve(invite_code:)
      user = current_user!(context)
      raise GraphQL::ExecutionError, 'You already belong to a team.' if user.team_membership
      team = Team.find_by(invite_digest: OpenSSL::HMAC.hexdigest('SHA256', ENV.fetch('INVITE_CODE_PEPPER'), invite_code.strip))
      raise GraphQL::ExecutionError, 'Invite code is invalid or expired.' unless team
      Team.transaction do
        team.lock!
        raise GraphQL::ExecutionError, 'This team is full.' if team.team_memberships.count >= 6
        TeamMembership.create!(team: team, user: user, role: 'member')
      end
      team
    end
  end
end
