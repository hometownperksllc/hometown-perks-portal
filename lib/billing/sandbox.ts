import {SquareClient,SquareEnvironment} from 'square';

export function sandboxConfiguration(){
 const token=process.env.SQUARE_SANDBOX_ACCESS_TOKEN;
 const locationId=process.env.SQUARE_SANDBOX_LOCATION_ID;
 if(!token || !locationId || (process.env.SQUARE_ENVIRONMENT==='production' && token===process.env.SQUARE_ACCESS_TOKEN))return null;
 return {token,locationId};
}

export function sandboxClient(){
 const config=sandboxConfiguration();
 if(!config)throw new Error('Sandbox credentials are not configured');
 // This constructor can never select production, regardless of other billing settings.
 return new SquareClient({token:config.token,environment:SquareEnvironment.Sandbox});
}
