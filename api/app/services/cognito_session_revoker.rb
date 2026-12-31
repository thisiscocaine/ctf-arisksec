class CognitoSessionRevoker
  class << self
    # Lock order is identity-state -> user. All session-issuing/revoking code
    # follows the same order to serialize login against logout/recovery.
    def revoke!(cognito_sub:, remove_passkeys: false, demote: false)
      subject = cognito_sub.to_s
      raise ArgumentError, 'Cognito subject is required' if subject.blank?

      now = Time.current
      CognitoIdentityState.transaction do
        state = CognitoIdentityState.create_or_find_by!(cognito_sub: subject)
        state.lock!
        state.update!(tokens_valid_after: [state.tokens_valid_after, now].compact.max)

        user = User.lock.find_by(cognito_sub: subject)
        if user
          attributes = { cognito_tokens_valid_after: [user.cognito_tokens_valid_after, now].compact.max }
          attributes[:role] = 'competitor' if demote
          attributes[:passkey_generation] = user.passkey_generation.to_i + 1 if remove_passkeys
          user.update!(attributes)
          WebSession.where(user_id: user.id, revoked_at: nil).update_all(revoked_at: now, updated_at: now)

          if remove_passkeys
            Passkey.where(user_id: user.id).delete_all
            WebauthnChallenge.where(user_id: user.id).delete_all
          end
        end
      end
      true
    end
  end
end
