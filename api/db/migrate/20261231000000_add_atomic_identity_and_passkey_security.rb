class AddAtomicIdentityAndPasskeySecurity < ActiveRecord::Migration[8.0]
  def up
    create_table :cognito_identity_states do |t|
      t.string :cognito_sub, null: false
      t.datetime :tokens_valid_after
      t.timestamps
    end
    add_index :cognito_identity_states, :cognito_sub, unique: true

    add_column :users, :cognito_username, :string
    add_column :users, :passkey_generation, :integer, null: false, default: 0

    add_column :web_sessions, :authenticated_at, :datetime
    add_column :web_sessions, :authentication_level, :integer, null: false, default: 1
    add_column :web_sessions, :step_up_expires_at, :datetime
    add_column :web_sessions, :step_up_authentication_level, :integer, null: false, default: 0
    execute 'UPDATE web_sessions SET authenticated_at = created_at WHERE authenticated_at IS NULL'
    change_column_null :web_sessions, :authenticated_at, false

    add_reference :webauthn_challenges, :web_session, null: true, foreign_key: true
    add_column :webauthn_challenges, :security_generation, :integer
  end

  def down
    remove_column :webauthn_challenges, :security_generation
    remove_reference :webauthn_challenges, :web_session, foreign_key: true
    remove_column :web_sessions, :step_up_authentication_level
    remove_column :web_sessions, :step_up_expires_at
    remove_column :web_sessions, :authentication_level
    remove_column :web_sessions, :authenticated_at
    remove_column :users, :passkey_generation
    remove_column :users, :cognito_username
    drop_table :cognito_identity_states
  end
end
