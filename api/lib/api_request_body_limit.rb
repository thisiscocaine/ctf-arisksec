require 'stringio'

class ApiRequestBodyLimit
  MAX_BYTES = 1_048_576
  TOO_LARGE = [
    413,
    {
      'Content-Type' => 'application/json; charset=utf-8',
      'Cache-Control' => 'no-store',
      'X-Content-Type-Options' => 'nosniff'
    },
    ['{"error":"Request body too large."}']
  ].freeze

  def initialize(app)
    @app = app
  end

  def call(env)
    content_length = env['CONTENT_LENGTH'].to_s
    if content_length.match?(/\A\d+\z/) && content_length.to_i > MAX_BYTES
      return TOO_LARGE
    end

    input = env['rack.input']
    body = input ? input.read(MAX_BYTES + 1).to_s : ''
    return TOO_LARGE if body.bytesize > MAX_BYTES

    # Replace the input with the bounded in-memory copy so a chunked request
    # cannot evade the limit after the first read.
    env['rack.input'] = StringIO.new(body)
    env['CONTENT_LENGTH'] = body.bytesize.to_s
    @app.call(env)
  end
end
