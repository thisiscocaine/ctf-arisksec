class WebSession < ApplicationRecord
  belongs_to :user
  has_many :webauthn_challenges, dependent: :delete_all

  scope :active, -> { where(revoked_at: nil).where('expires_at > ?', Time.current) }

  validates :authentication_level, inclusion: { in: 1..4 }
  validates :step_up_authentication_level, numericality: { only_integer: true, greater_than_or_equal_to: 0, less_than_or_equal_to: 4 }
end
