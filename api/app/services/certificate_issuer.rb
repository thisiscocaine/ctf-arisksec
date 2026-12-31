class CertificateIssuer
  def initialize(user:, event:)
    @user, @event = user, event
  end

  def issue_if_complete!
    registration = EventRegistration.find_by(user: @user, event: @event)
    return nil unless registration
    required_ids = @event.event_challenges.where(required: true).pluck(:challenge_id)
    return nil if required_ids.empty?
    solved_ids = Solve.where(user: @user, event: @event, challenge_id: required_ids).distinct.pluck(:challenge_id)
    return nil unless (required_ids - solved_ids).empty?
    Certificate.create_or_find_by!(user: @user, event: @event) do |cert|
      cert.uuid = SecureRandom.uuid
      cert.issued_at = Time.current
      cert.credly_status = 'not_connected'
      cert.credential_json = build_credential(cert)
    end
  end

  private
  def build_credential(cert)
    api_base = ENV.fetch('API_PUBLIC_BASE', 'https://api.sagarpanthi.com.np')
    public_url = "#{api_base}/credentials/#{cert.uuid}"
    badge_url = "#{api_base}/badges/#{@event.slug}.json"
    # Never publish a deterministic email hash: email addresses are guessable.
    # An opaque per-credential subject keeps the public assertion free of PII.
    recipient_id = "urn:uuid:#{SecureRandom.uuid}"
    body = {
      '@context' => 'https://w3id.org/openbadges/v2', type: 'Assertion', id: public_url,
      recipient: { type: 'id', hashed: false, identity: recipient_id },
      badge: { type: 'BadgeClass', id: badge_url, name: "#{@event.title} — Complete Solver", description: "Completed all required challenges in #{@event.title}.", image: "#{ENV.fetch('PUBLIC_SITE_URL', 'https://www.sagarpanthi.com.np')}/badge-mark.svg", issuer: "#{api_base}/issuer.json" },
      verification: { type: 'HostedBadge' }, issuedOn: Time.current.iso8601,
      evidence: [{ id: public_url, narrative: "Server-side verified completion of all required challenges in event #{@event.slug}." }]
    }
    signature = OpenSSL::HMAC.hexdigest('SHA256', ENV.fetch('CERTIFICATE_SIGNING_KEY'), body.to_json)
    body.merge(proof: { type: 'HMAC-SHA256', purpose: 'assertion-integrity', value: signature }).to_json
  end
end
