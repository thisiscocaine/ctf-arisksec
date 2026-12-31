class AbuseLimiter
  CLEANUP_CACHE_KEY = 'ctf-arisksec:abuse-data-cleanup:v1'

  def self.enforce!(user:, bucket:, limit:, window:, ip: nil)
    slot = Time.at(Time.now.to_i / window * window).utc
    subject = user ? "user:#{user.id}" : "ip:#{Digest::SHA256.hexdigest(ip.to_s)}"
    key = Digest::SHA256.hexdigest("#{subject}:#{bucket}:#{slot.to_i}")
    counter = AbuseCounter.create_or_find_by!(counter_key: key, window_started_at: slot) { |row| row.count = 0 }
    counter.with_lock { counter.increment!(:count) }
    cleanup_expired_data!
    raise ChallengeEngine::Rejected, 'Too many attempts. Wait before trying again.' if counter.count > limit
  end

  def self.cleanup_expired_data!
    # Keep these high-cardinality operational tables bounded. The in-process
    # cache prevents a cleanup scan on every request; multiple ECS tasks may
    # each perform a bounded cleanup once per hour.
    Rails.cache.fetch(CLEANUP_CACHE_KEY, expires_in: 1.hour) do
      AbuseCounter.where('window_started_at < ?', 48.hours.ago).in_batches(of: 1000).delete_all
      WebauthnChallenge.where('expires_at < ?', 24.hours.ago).in_batches(of: 1000).delete_all
      WebSession.where('expires_at < ?', 30.days.ago).in_batches(of: 1000).delete_all
      true
    end
  end
  private_class_method :cleanup_expired_data!
end
