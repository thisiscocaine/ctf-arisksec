class Passkey < ApplicationRecord
  belongs_to :user
  validates :external_id, :public_key, presence: true
  validates :external_id, uniqueness: true
  validates :sign_count, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :enrollment_assurance_level, inclusion: { in: 1..4 }
end
