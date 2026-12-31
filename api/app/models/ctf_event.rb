class CtfEvent < ApplicationRecord
  has_many :event_challenges, dependent: :destroy
  has_many :challenges, through: :event_challenges
  has_many :event_registrations, dependent: :destroy
  has_many :registered_users, through: :event_registrations, source: :user
  has_many :solves, foreign_key: :ctf_event_id, dependent: :destroy
  has_many :certificates, foreign_key: :ctf_event_id, dependent: :destroy
  enum :status, { draft: 'draft', registration: 'registration', live: 'live', ended: 'ended' }, validate: true
  validates :slug, :title, presence: true
  validates :slug, uniqueness: true
end
