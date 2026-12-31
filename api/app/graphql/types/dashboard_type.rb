module Types
  class DashboardType < BaseObject
    field :me, UserType, null: false
    field :points, Integer, null: false
    field :solves, Integer, null: false
    field :rank, Integer, null: true
    field :events_played, Integer, null: false
    field :certificates, Integer, null: false
    field :passkeys, [PasskeyType], null: false
    field :events, [EventType], null: false
    field :my_team, TeamType, null: true
    field :challenges, [ChallengeType], null: false
    field :leaderboard, [LeaderboardEntryType], null: false
    field :hall_of_fame, [HallEntryType], null: false
    field :certificates_list, [CertificateType], null: false

    def points = context[:current_user].total_points
    def solves = context[:current_user].total_solves
    def rank = RankingService.rank_for(context[:current_user])
    def events_played = EventRegistration.where(user: context[:current_user]).count
    def certificates = context[:current_user].certificates.count
    def passkeys = context[:current_user].passkeys.order(created_at: :desc).limit(10)
    def events = CtfEvent.where(status: %w[registration live ended]).order(starts_at: :desc).limit(50)
    def my_team = context[:current_user].team
    def challenges
      Challenge.joins(event_challenges: :event)
        .where(active: true, ctf_events: { status: 'live' })
        .distinct.order(:id).limit(100)
    end
    def leaderboard = RankingService.leaderboard(limit: 20)
    def hall_of_fame = RankingService.hall_of_fame(limit: 20)
    def certificates_list = context[:current_user].certificates.includes(:event).order(issued_at: :desc).limit(100)
  end
end
