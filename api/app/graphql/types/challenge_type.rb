module Types
  class ChallengeType < BaseObject
    field :id, ID, null: false
    field :slug, String, null: false
    field :title, String, null: false
    field :category, String, null: false
    field :difficulty, String, null: false
    field :points, Integer, null: false
    field :description, String, null: false
    field :solved, Boolean, null: false
    field :attempts, Integer, null: false
    field :flag_configured, Boolean, null: false

    def solved
      relation = Solve.where(user: context[:current_user], challenge: object)
      relation = relation.where(ctf_event_id: context[:challenge_event_id]) if context[:challenge_event_id]
      relation.exists?
    end
    def attempts
      relation = Submission.where(user: context[:current_user], challenge: object)
      relation = relation.where(ctf_event_id: context[:challenge_event_id]) if context[:challenge_event_id]
      relation.count
    end
    def flag_configured = object.flag_hmac.present?
  end
end
