export function canReadGoal(user, goal) {
  return user.role === "admin"
    || Number(goal.owner_id) === Number(user.id)
    || (user.role === "manager" && Number(goal.manager_id) === Number(user.id));
}

export function canReviewGoal(user, goal) {
  return user.role === "admin"
    || (user.role === "manager" && Number(goal.manager_id) === Number(user.id));
}
