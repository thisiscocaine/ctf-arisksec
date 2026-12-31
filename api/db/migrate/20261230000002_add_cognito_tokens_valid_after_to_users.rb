class AddCognitoTokensValidAfterToUsers < ActiveRecord::Migration[8.0]
  def change
    add_column :users, :cognito_tokens_valid_after, :datetime
  end
end
