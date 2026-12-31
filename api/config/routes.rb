Rails.application.routes.draw do
  post '/auth/session', to: 'sessions#create'
  post '/auth/reauthenticate', to: 'sessions#reauthenticate'
  post '/auth/password-recovery', to: 'password_recoveries#create'
  put '/auth/password-recovery', to: 'password_recoveries#update'
  get '/auth/session', to: 'sessions#show'
  delete '/auth/session', to: 'sessions#destroy'
  post '/auth/passkeys/registration/options', to: 'passkeys#registration_options'
  post '/auth/passkeys/registration/verify', to: 'passkeys#registration_verify'
  post '/auth/passkeys/authentication/options', to: 'passkeys#authentication_options'
  post '/auth/passkeys/authentication/verify', to: 'passkeys#authentication_verify'
  delete '/auth/passkeys/:credential_id', to: 'passkeys#destroy'
  post '/graphql', to: 'graphql#execute'
  get '/up', to: proc { [200, { 'Content-Type' => 'application/json', 'Cache-Control' => 'no-store' }, ['{"ok":true,"service":"ctf-arisksec-api","version":"2.1.0"}']] }
  get '/credentials/:uuid', to: 'credentials#show'
  get '/issuer.json', to: 'credentials#issuer'
  get '/badges/:slug.json', to: 'credentials#badge'
end
