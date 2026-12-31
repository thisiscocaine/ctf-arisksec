class EventChallenge < ApplicationRecord
  belongs_to :event, class_name: 'CtfEvent'
  belongs_to :challenge
end
