class CredentialsController < ApplicationController
  def show
    cert = Certificate.find_by!(uuid: params[:uuid])
    credential = JSON.parse(cert.credential_json)
    proof = credential.delete('proof')
    expected = OpenSSL::HMAC.hexdigest('SHA256', ENV.fetch('CERTIFICATE_SIGNING_KEY'), credential.to_json)
    supplied = proof.is_a?(Hash) ? proof['value'].to_s : ''
    raise ActionController::NotFound unless supplied.present? && supplied.bytesize == expected.bytesize &&
      ActiveSupport::SecurityUtils.secure_compare(expected, supplied)

    credential['proof'] = proof
    render json: credential, content_type: 'application/json'
  end

  def badge
    event = CtfEvent.where(status: %w[registration live ended]).find_by!(slug: params[:slug])
    api_base = public_api_base
    render json: {
      '@context' => 'https://w3id.org/openbadges/v2',
      id: "#{api_base}/badges/#{event.slug}.json",
      type: 'BadgeClass',
      name: "#{event.title} — Complete Solver",
      description: "Completed every required challenge in #{event.title}.",
      image: "#{public_site_url}/badge-mark.svg",
      issuer: "#{api_base}/issuer.json"
    }
  end

  def issuer
    render json: {
      '@context' => 'https://w3id.org/openbadges/v2',
      id: "#{public_api_base}/issuer.json",
      type: 'Issuer',
      name: 'CTF-arisksec',
      url: public_site_url,
      email: ENV.fetch('ISSUER_CONTACT_EMAIL')
    }
  end

  private

  def public_api_base
    ENV.fetch('API_PUBLIC_BASE').delete_suffix('/')
  end

  def public_site_url
    ENV.fetch('PUBLIC_SITE_URL').delete_suffix('/')
  end
end
