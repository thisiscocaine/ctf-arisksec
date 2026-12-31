class CreateCtfArisksecCore < ActiveRecord::Migration[8.0]
  def change
    create_table :users do |t|
      t.string :cognito_sub, null: false
      t.string :email, null: false
      t.string :handle, null: false
      t.string :role, null: false, default: 'competitor'
      t.timestamps
    end
    add_index :users, :cognito_sub, unique: true
    add_index :users, :email, unique: true
    add_index :users, :handle, unique: true

    create_table :web_sessions do |t|
      t.references :user, null: false, foreign_key: true
      t.string :token_digest, null: false
      t.string :csrf_token, null: false
      t.datetime :expires_at, null: false
      t.datetime :revoked_at
      t.datetime :last_seen_at
      t.string :user_agent_digest
      t.timestamps
    end
    add_index :web_sessions, :token_digest, unique: true
    add_index :web_sessions, [:user_id, :expires_at]
    add_index :web_sessions, :expires_at

    create_table :ctf_events do |t|
      t.string :slug, null: false
      t.string :title, null: false
      t.text :summary
      t.string :status, null: false, default: 'draft'
      t.datetime :starts_at
      t.datetime :ends_at
      t.boolean :team_mode, null: false, default: false
      t.timestamps
    end
    add_index :ctf_events, :slug, unique: true
    add_index :ctf_events, :status

    create_table :challenges do |t|
      t.string :slug, null: false
      t.string :title, null: false
      t.string :category, null: false
      t.string :difficulty, null: false
      t.integer :points, null: false
      t.text :description, null: false
      t.string :flag_hmac, limit: 64
      t.boolean :active, null: false, default: true
      t.boolean :requires_isolated_runner, null: false, default: false
      t.timestamps
    end
    add_index :challenges, :slug, unique: true
    add_index :challenges, [:category, :difficulty]

    create_table :event_challenges do |t|
      t.references :event, null: false, foreign_key: { to_table: :ctf_events }
      t.references :challenge, null: false, foreign_key: true
      t.boolean :required, null: false, default: true
      t.integer :points_override
      t.timestamps
    end
    add_index :event_challenges, [:event_id, :challenge_id], unique: true

    create_table :event_registrations do |t|
      t.references :event, null: false, foreign_key: { to_table: :ctf_events }
      t.references :user, null: false, foreign_key: true
      t.datetime :registered_at, null: false
      t.timestamps
    end
    add_index :event_registrations, [:event_id, :user_id], unique: true

    create_table :teams do |t|
      t.string :name, null: false
      t.string :invite_digest, null: false
      t.references :owner, null: false, foreign_key: { to_table: :users }
      t.timestamps
    end
    add_index :teams, :name, unique: true
    add_index :teams, :invite_digest, unique: true

    create_table :team_memberships do |t|
      t.references :team, null: false, foreign_key: true
      t.references :user, null: false, foreign_key: true
      t.string :role, null: false, default: 'member'
      t.timestamps
    end
    add_index :team_memberships, [:team_id, :user_id], unique: true
    add_index :team_memberships, :user_id, unique: true

    create_table :submissions do |t|
      t.references :user, null: false, foreign_key: true
      t.references :challenge, null: false, foreign_key: true
      t.references :ctf_event, null: false, foreign_key: { to_table: :ctf_events }
      t.boolean :accepted, null: false, default: false
      t.timestamps
    end
    add_index :submissions, [:user_id, :challenge_id, :created_at]

    create_table :solves do |t|
      t.references :user, null: false, foreign_key: true
      t.references :challenge, null: false, foreign_key: true
      t.references :ctf_event, null: false, foreign_key: { to_table: :ctf_events }
      t.integer :points_awarded, null: false
      t.timestamps
    end
    add_index :solves, [:user_id, :challenge_id, :ctf_event_id], unique: true, name: 'idx_unique_user_event_challenge_solve'
    add_index :solves, [:ctf_event_id, :created_at]

    create_table :certificates do |t|
      t.string :uuid, null: false
      t.references :user, null: false, foreign_key: true
      t.references :ctf_event, null: false, foreign_key: { to_table: :ctf_events }
      t.datetime :issued_at, null: false
      t.string :credly_status, null: false, default: 'not_connected'
      t.longtext :credential_json, null: false
      t.timestamps
    end
    add_index :certificates, :uuid, unique: true
    add_index :certificates, [:user_id, :ctf_event_id], unique: true

    create_table :abuse_counters do |t|
      t.string :counter_key, null: false
      t.datetime :window_started_at, null: false
      t.integer :count, null: false, default: 0
      t.timestamps
    end
    add_index :abuse_counters, [:counter_key, :window_started_at], unique: true
    add_index :abuse_counters, :window_started_at
  end
end
