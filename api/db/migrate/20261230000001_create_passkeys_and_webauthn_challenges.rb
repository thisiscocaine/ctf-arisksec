class CreatePasskeysAndWebauthnChallenges < ActiveRecord::Migration[8.0]
  def change
    add_column :users, :webauthn_user_handle, :string
    add_index :users, :webauthn_user_handle, unique: true

    create_table :passkeys do |t|
      t.references :user, null: false, foreign_key: true
      t.string :external_id, null: false
      t.text :public_key, null: false
      t.bigint :sign_count, null: false, default: 0
      t.string :label
      t.json :transports
      t.datetime :last_used_at
      t.timestamps
    end
    add_index :passkeys, :external_id, unique: true
    add_index :passkeys, :user_id

    create_table :webauthn_challenges do |t|
      t.string :challenge_id, null: false
      t.references :user, null: true, foreign_key: true
      t.string :purpose, null: false
      t.string :challenge, null: false
      t.datetime :expires_at, null: false
      t.datetime :used_at
      t.timestamps
    end
    add_index :webauthn_challenges, :challenge_id, unique: true
    add_index :webauthn_challenges, [:purpose, :expires_at]
    add_index :webauthn_challenges, :expires_at
  end
end
