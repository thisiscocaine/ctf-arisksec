# Credly is intentionally not invoked until CTF-arisksec has an approved Issuer
# account and the exact API contract, template ID and credentials from Credly.
# A public Open Badges credential is created independently by CertificateIssuer.
class CredlyIssuer
  def self.enabled?
    ENV['CREDLY_API_BASE'].present? && ENV['CREDLY_API_TOKEN'].present? && ENV['CREDLY_BADGE_TEMPLATE_ID'].present? && ENV['CREDLY_API_CONTRACT_CONFIRMED'] == 'true'
  end

  def self.issue!(certificate)
    raise 'Credly issuer integration is not configured and verified.' unless enabled?
    # Do not guess a Credly endpoint. Install the organization-approved adapter
    # here after Credly supplies its API documentation and issuer credentials.
    raise 'Credly API adapter must be configured against the approved issuer contract.'
  end
end
