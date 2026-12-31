class User < ApplicationRecord
  has_many :web_sessions, dependent: :delete_all
  has_many :event_registrations, dependent: :delete_all
  has_many :events, through: :event_registrations, source: :event
  has_many :solves, dependent: :delete_all
  has_many :submissions, dependent: :delete_all
  has_many :certificates, dependent: :delete_all
  has_many :passkeys, dependent: :destroy
  has_many :webauthn_challenges, dependent: :delete_all
  has_one :team_membership, dependent: :destroy
  has_one :team, through: :team_membership

  validates :cognito_sub, :email, :handle, presence: true
  validates :passkey_generation, numericality: { only_integer: true, greater_than_or_equal_to: 0 }
  validates :email, :handle, uniqueness: { case_sensitive: false }
  validates :handle, format: { with: /\A[A-Za-z0-9_-]{3,24}\z/ }

  def public_json
    { id: id, email: email, handle: handle, role: role }
  end
  def total_points = solves.sum(:points_awarded)
  def total_solves = solves.count
end
