class EventRegistration < ApplicationRecord
  belongs_to :event, class_name: 'CtfEvent'
  belongs_to :user
end
