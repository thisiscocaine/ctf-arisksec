class Submission < ApplicationRecord
  belongs_to :user
  belongs_to :challenge
  belongs_to :event, class_name: 'CtfEvent', foreign_key: :ctf_event_id
end
