// npm run readers                    who opened the most questions in the last 7 days
// npm run readers -- block <email>   stop an account      npm run readers -- unblock <email>
import { connect } from '../src/db.js';

const [action, email] = process.argv.slice(2);
const { client, db } = await connect();
try {
  if (action === 'block' || action === 'unblock') {
    const { matchedCount } = await db.collection('users').updateMany({ email }, action === 'block' ? { $set: { blocked: true } } : { $unset: { blocked: '' } });
    console.log(matchedCount ? `${action}ed ${email} (takes effect within 30 seconds)` : `No account with ${email}`);
  } else {
    const rows = await db.collection('views').aggregate([
      { $project: { viewer: 1, day: 1, seen: { $size: { $ifNull: ['$seen', []] } }, listed: { $size: { $ifNull: ['$listed', []] } }, over: { $cond: [{ $ifNull: ['$over', false] }, 1, 0] } } },
      { $group: { _id: '$viewer', opened: { $sum: '$seen' }, busiestDay: { $max: '$seen' }, listed: { $sum: '$listed' }, days: { $sum: 1 }, daysAtLimit: { $sum: '$over' } } },
      { $sort: { opened: -1 } }, { $limit: 25 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
    ]).toArray();
    console.table(rows.map(({ _id, u, ...r }) => ({ reader: u[0]?.email || _id, ...r, blocked: Boolean(u[0]?.blocked) })));
  }
} finally { await client.close(); }
