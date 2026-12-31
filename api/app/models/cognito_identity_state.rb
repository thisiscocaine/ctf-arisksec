class CognitoIdentityState < ApplicationRecord
  validates :cognito_sub, presence: true, uniqueness: true
end
