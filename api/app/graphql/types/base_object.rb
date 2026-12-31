module Types
  class BaseObject < GraphQL::Schema::Object
    field_class GraphQL::Types::Relay::BaseField
  end
end
