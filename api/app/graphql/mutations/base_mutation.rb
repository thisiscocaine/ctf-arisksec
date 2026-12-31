module Mutations
  class BaseMutation < GraphQL::Schema::Mutation
    def current_user!(context)
      context[:current_user] || raise(GraphQL::ExecutionError, 'Sign in required.')
    end
    def admin!(context)
      user = current_user!(context)
      raise GraphQL::ExecutionError, 'Administrator permission required.' unless user.role == 'admin'
      user
    end
  end
end
