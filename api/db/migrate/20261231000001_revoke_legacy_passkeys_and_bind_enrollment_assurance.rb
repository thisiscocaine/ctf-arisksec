class RevokeLegacyPasskeysAndBindEnrollmentAssurance < ActiveRecord::Migration[8.0]
  def up
    add_column :webauthn_challenges, :required_assurance_level, :integer, null: false, default: 1
    add_column :passkeys, :enrollment_assurance_level, :integer, null: false, default: 1

    # Credentials enrolled by earlier builds have no trustworthy record of
    # recent step-up authentication. Revoke them rather than grandfathering
    # potentially attacker-added authenticators into the hardened release.
    execute <<~SQL
      UPDATE users
      SET passkey_generation = passkey_generation + 1
      WHERE EXISTS (
        SELECT 1 FROM passkeys
        WHERE passkeys.user_id = users.id
      )
    SQL
    execute 'DELETE FROM webauthn_challenges'
    execute 'DELETE FROM passkeys'

    # All pre-hardening sessions were issued before the current assurance and
    # revocation checks. Force a clean authentication after this upgrade.
    execute 'UPDATE web_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE revoked_at IS NULL'
  end

  def down
    raise ActiveRecord::IrreversibleMigration,
      'Legacy passkeys and sessions were intentionally revoked and cannot be restored.'
  end
end
