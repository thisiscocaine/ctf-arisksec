module Types
  class QueryType < BaseObject
    field :dashboard, DashboardType, null: false
    field :me, UserType, null: false
    field :events, [EventType], null: false
    field :challenges, [ChallengeType], null: false do
      argument :event_slug, String, required: false
    end
    field :leaderboard, [LeaderboardEntryType], null: false do
      argument :limit, Integer, required: false, default_value: 50
    end
    field :hall_of_fame, [HallEntryType], null: false do
      argument :limit, Integer, required: false, default_value: 50
    end
    field :my_certificates, [CertificateType], null: false
    field :my_passkeys, [PasskeyType], null: false
    field :my_team, TeamType, null: true
    field :organizer_events, [EventType], null: false
    field :challenge_catalogue, [ChallengeType], null: false

    def dashboard = {}
    def me = context[:current_user]
    def events = CtfEvent.where(status: %w[registration live ended]).order(starts_at: :desc).limit(100)
    def challenges(event_slug: nil)
      return Challenge.none if event_slug.blank?
      event = CtfEvent.find_by(slug: event_slug, status: 'live')
      return Challenge.none unless event
      context[:challenge_event_id] = event.id
      event.challenges.where(active: true).distinct.includes(:solves).limit(100)
    end
    def leaderboard(limit: 50)
      RankingService.leaderboard(limit: limit)
    end
    def hall_of_fame(limit: 50)
      RankingService.hall_of_fame(limit: limit)
    end
    def my_certificates = context[:current_user].certificates.includes(:event).order(issued_at: :desc).limit(100)
    def my_passkeys = context[:current_user].passkeys.order(created_at: :desc).limit(10)
    def my_team = context[:current_user].team
    def organizer_events
      raise GraphQL::ExecutionError, 'Administrator permission required.' unless context[:current_user].role == 'admin'
      CtfEvent.order(created_at: :desc)
    end
    def challenge_catalogue
      raise GraphQL::ExecutionError, 'Administrator permission required.' unless context[:current_user].role == 'admin'
      Challenge.order(category: :asc, difficulty: :desc, title: :asc).limit(250)
    end
  end
end
