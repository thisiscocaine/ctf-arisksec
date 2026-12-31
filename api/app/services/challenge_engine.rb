class ChallengeEngine
  class Rejected < StandardError; end
  MAX_ATTEMPTS_PER_MINUTE = 12

  def initialize(user:, event_slug:, challenge_id:, submitted_flag:)
    @user, @event_slug, @challenge_id, @submitted_flag = user, event_slug, challenge_id, submitted_flag.to_s
  end

  def call
    normalized_flag = @submitted_flag.strip
    raise Rejected, 'Flag format is invalid.' unless normalized_flag.valid_encoding? && normalized_flag.bytesize.between?(12, 256)

    challenge = Challenge.find_by(id: @challenge_id, active: true)
    raise Rejected, 'Challenge is not available.' unless challenge

    event_challenge = EventChallenge.joins(:event).find_by(
      challenge_id: challenge.id,
      ctf_events: { status: 'live', slug: @event_slug }
    )
    raise Rejected, 'Challenge is not attached to a live event.' unless event_challenge

    registration = EventRegistration.find_by(user_id: @user.id, event_id: event_challenge.event_id)
    raise Rejected, 'Register for this event before submitting flags.' unless registration

    AbuseLimiter.enforce!(user: @user, bucket: "flag:#{challenge.id}", limit: MAX_ATTEMPTS_PER_MINUTE, window: 60)
    existing = Solve.find_by(user_id: @user.id, challenge_id: challenge.id, ctf_event_id: event_challenge.event_id)
    if existing
      certificate = CertificateIssuer.new(user: @user, event: event_challenge.event).issue_if_complete!
      return result(
        correct: true, already_solved: true, points: 0,
        event_completed: certificate.present?, certificate_id: certificate&.uuid,
        message: certificate ? 'This challenge is already solved. Your completion certificate is ready.' : 'This challenge is already solved.'
      )
    end

    expected = challenge.flag_hmac.to_s
    raise Rejected, 'Challenge flag is not configured yet.' unless expected.match?(/\A[0-9a-f]{64}\z/i)

    candidate = OpenSSL::HMAC.hexdigest('SHA256', ENV.fetch('FLAG_HMAC_KEY'), normalized_flag)
    submission = Submission.create!(user: @user, challenge: challenge, event: event_challenge.event, accepted: false)

    unless ActiveSupport::SecurityUtils.secure_compare(expected, candidate)
      return result(correct: false, already_solved: false, points: 0, message: 'Incorrect flag. Review the evidence and try again.')
    end

    awarded_points = event_challenge.points_override || challenge.points
    Certificate.transaction do
      # Event ending and solve acceptance serialize on the event row. A flag
      # verified just before an organizer ends the event must not score after it.
      event_challenge.event.lock!
      raise Rejected, 'This event is no longer accepting submissions.' unless event_challenge.event.live?
      raise Rejected, 'Register for this event before submitting flags.' unless EventRegistration.exists?(user_id: @user.id, event_id: event_challenge.event_id)

      submission.update!(accepted: true)
      Solve.create!(
        user: @user,
        challenge: challenge,
        event: event_challenge.event,
        points_awarded: awarded_points
      )
    end

    cert = CertificateIssuer.new(user: @user, event: event_challenge.event).issue_if_complete!
    result(
      correct: true,
      already_solved: false,
      points: awarded_points,
      event_completed: cert.present?,
      certificate_id: cert&.uuid,
      message: cert ? 'Correct flag. Event completed — certificate issued.' : 'Correct flag. Points awarded.'
    )
  rescue ActiveRecord::RecordNotUnique
    result(correct: true, already_solved: true, points: 0, message: 'This challenge is already solved.')
  end

  private

  def result(correct:, already_solved:, points:, message:, event_completed: false, certificate_id: nil)
    {
      correct: correct,
      already_solved: already_solved,
      points: points,
      event_completed: event_completed,
      certificate_id: certificate_id,
      message: message
    }
  end
end
