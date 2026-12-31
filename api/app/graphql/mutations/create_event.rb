module Mutations
  class CreateEvent < BaseMutation
    argument :slug, String, required: true
    argument :title, String, required: true
    argument :summary, String, required: false
    type Types::EventType

    def resolve(slug:, title:, summary: nil)
      admin!(context)
      CtfEvent.create!(
        slug: slug.to_s.parameterize,
        title: title.to_s.strip,
        summary: summary.to_s.strip.presence,
        status: 'draft'
      )
    rescue ActiveRecord::RecordInvalid => e
      raise GraphQL::ExecutionError, e.record.errors.full_messages.to_sentence
    end
  end
end
