FROM ruby:3.4.13-slim AS build
ENV BUNDLE_PATH=/usr/local/bundle BUNDLE_WITHOUT=development:test
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends build-essential default-libmysqlclient-dev pkg-config ca-certificates && rm -rf /var/lib/apt/lists/*
COPY Gemfile ./
RUN gem install bundler -v '~> 2.5' && bundle install
COPY . .
RUN bundle exec bootsnap precompile app/ lib/

FROM ruby:3.4.13-slim AS runtime
ENV RAILS_ENV=production RACK_ENV=production BUNDLE_PATH=/usr/local/bundle BUNDLE_WITHOUT=development:test RAILS_LOG_TO_STDOUT=true
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libmariadb3 ca-certificates curl && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o /usr/local/share/ca-certificates/aws-rds-global-bundle.crt \
    && update-ca-certificates \
    && apt-get purge -y --auto-remove curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system rails && useradd --system --gid rails --home-dir /app rails
COPY --from=build /usr/local/bundle /usr/local/bundle
COPY --from=build --chown=rails:rails /app /app
USER rails
EXPOSE 3000
CMD ["/app/bin/start-api"]
