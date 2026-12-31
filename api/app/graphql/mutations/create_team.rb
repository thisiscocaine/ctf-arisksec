module Mutations
  class CreateTeam < BaseMutation
    argument :name, String, required: true
    field :team, Types::TeamType, null: false
    field :invite_code, String, null: false
    def resolve(name:)
      user = current_user!(context)
      raise GraphQL::ExecutionError, 'You already belong to a team.' if user.team_membership
      raw = "ARISK-#{SecureRandom.alphanumeric(20).upcase}"
      team = Team.transaction do
        record = Team.create!(name: name.strip, owner: user, invite_digest: OpenSSL::HMAC.hexdigest('SHA256', ENV.fetch('INVITE_CODE_PEPPER'), raw))
        TeamMembership.create!(team: record, user: user, role: 'owner')
        record
      end
      { team: team, invite_code: raw }
    rescue ActiveRecord::RecordInvalid => e
      raise GraphQL::ExecutionError, e.record.errors.full_messages.to_sentence
    end
  end
end
