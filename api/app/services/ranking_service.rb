class RankingService
  MAX_LIMIT = 100

  def self.leaderboard(limit: 50)
    safe_limit = [[limit.to_i, 1].max, MAX_LIMIT].min
    User.joins(:solves)
      .group('users.id', 'users.handle')
      .select('users.id, users.handle, SUM(solves.points_awarded) AS total_points, COUNT(solves.id) AS total_solves')
      .order(Arel.sql('total_points DESC, LOWER(users.handle) ASC'))
      .limit(safe_limit)
      .each_with_index.map do |row, index|
        { rank: index + 1, handle: row.handle, points: row.total_points.to_i, solves: row.total_solves.to_i }
      end
  end

  def self.hall_of_fame(limit: 50)
    safe_limit = [[limit.to_i, 1].max, MAX_LIMIT].min
    certificate_totals = Certificate.select('user_id, COUNT(*) AS completed_events').group(:user_id)
    solve_totals = Solve.select('user_id, SUM(points_awarded) AS total_points').group(:user_id)

    User.joins("INNER JOIN (#{certificate_totals.to_sql}) certificate_totals ON certificate_totals.user_id = users.id")
      .joins("LEFT JOIN (#{solve_totals.to_sql}) solve_totals ON solve_totals.user_id = users.id")
      .select('users.id, users.handle, certificate_totals.completed_events, COALESCE(solve_totals.total_points, 0) AS total_points')
      .order(Arel.sql('certificate_totals.completed_events DESC, total_points DESC, LOWER(users.handle) ASC'))
      .limit(safe_limit)
      .each_with_index.map do |row, index|
        { rank: index + 1, handle: row.handle, points: row.total_points.to_i, completed_events: row.completed_events.to_i }
      end
  end

  def self.rank_for(user)
    score = Solve.where(user_id: user.id).sum(:points_awarded)
    return nil if score.zero?

    score_totals = Solve.select('user_id, SUM(points_awarded) AS total_points').group(:user_id)
    higher_scores = User.from("(#{score_totals.to_sql}) ranked_scores")
      .where('ranked_scores.total_points > ?', score)
      .count
    higher_scores + 1
  end
end
