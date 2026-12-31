class WebauthnChallenge < ApplicationRecord
  belongs_to :user, optional: true
  belongs_to :web_session, optional: true

  scope :unconsumed, -> { where(used_at: nil).where('expires_at > ?', Time.current) }

  validates :required_assurance_level, inclusion: { in: 1..4 }, allow_nil: true
end
