class Challenge < ApplicationRecord
  has_many :event_challenges, dependent: :destroy
  has_many :events, through: :event_challenges
  has_many :solves, dependent: :destroy
  has_many :submissions, dependent: :destroy
  validates :slug, :title, :category, :difficulty, :description, presence: true
  validates :slug, uniqueness: true
  validates :points, numericality: { greater_than: 0, less_than_or_equal_to: 10000 }
end
