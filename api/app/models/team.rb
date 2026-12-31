class Team < ApplicationRecord
  belongs_to :owner, class_name: 'User'
  has_many :team_memberships, dependent: :destroy
  has_many :members, through: :team_memberships, source: :user
  validates :name, presence: true, uniqueness: { case_sensitive: false }, length: { in: 3..32 }
end
