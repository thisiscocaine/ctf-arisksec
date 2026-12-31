class CtfArisksecSchema < GraphQL::Schema
  query Types::QueryType
  mutation Types::MutationType
  max_depth 12
  max_complexity 300
  default_max_page_size 100
end
